const express = require('express');
const router = express.Router({ mergeParams: true });
const Session = require('../models/Session');
const Case = require('../models/Case');
const Entity = require('../models/Entity');
const { decrypt } = require('../utils/encryption');
const OpenAI = require('openai').default;
const crypto = require('crypto');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const serverCache = new Map();
const GROQ_MODEL = 'llama-3.3-70b-versatile';

// Helper to extract JSON from LLM responses (handles markdown and deepseek <think> tags)
function extractJSON(raw) {
  let cleaned = raw;
  // Remove <think>...</think> blocks if present
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/g, '');
  // Extract JSON from code blocks
  cleaned = cleaned.replace(/```json[\s\S]*?```/g, m => m.replace(/```json|```/g, ''))
    .replace(/```[\s\S]*?```/g, m => m.replace(/```/g, ''))
    .trim();

  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd === -1) {
    throw new Error(`No JSON object found in model response. Raw preview: ${raw.slice(0, 300)}`);
  }
  return cleaned.slice(jsonStart, jsonEnd + 1);
}

// ──────────────────────────────────────────────
// Pass 1: Translation & Normalization
// ──────────────────────────────────────────────
const PASS1_SYSTEM = `You are a legal translator. Translate any non-English text to formal English. Preserve the first-person ("I") perspective.
If it is already in English, return it exactly as is (fixing only obvious typos).
Return ONLY a JSON object mapping the input deposit IDs to their English translation.
Format: { "translations": { "depositId1": "Translated text", "depositId2": "Translated text" } }`;

// ──────────────────────────────────────────────
// Pass 2: Temporal Anchoring & NER
// ──────────────────────────────────────────────
const PASS2_SYSTEM = `You are a forensic legal AI specializing in temporal reconstruction. Your primary mission is to assign a precise date to EVERY event. A date of null is a FAILURE — avoid it at all costs.

TWO-PASS READING STRATEGY:
STEP 1 — Read ALL deposits first before assigning any dates. Build a mental picture of the full narrative arc, the sequence of events, and which deposits cluster together on the same day or night.
STEP 2 — Then assign dates, ensuring chronological consistency across the full set. A date you assign to deposit #3 must make sense relative to deposits #1, #2, and #4.

DEPOSITS ARE IN SESSION ORDER (oldest → newest). Use this as a chronological hint: earlier deposits likely describe earlier events unless the narrative explicitly jumps back in time.

ANCHORING STRATEGY (apply in order, use the first that works):
1. EXPLICIT DATE: A specific date/time is directly stated → use it exactly. Precision = "Exact".
2. RELATIVE TO BASE LAYER: Phrases like "that evening", "the next day", "a few days later", "the following week", "later that month" → calculate from Base Layer startDate/endDate. Precision = "Approximate".
3. ENVIRONMENTAL CUES: "bright full moon" → calculate nearest full moon to the Base Layer window. "Winter morning", "summer evening", festival/holiday references, monsoon/dry season → derive the most plausible date within the window. Precision = "Approximate".
4. LEGAL NARRATIVE SHORTHANDS: "the incident" / "that day" / "the night it happened" = the primary incident date from the Base Layer or the most anchored event. "After the complaint was filed" = after the case startDate. Resolve these confidently.
5. NARRATIVE SEQUENCE: If a deposit clearly happens BETWEEN two already-dated events, assign it a date between them. Events described in the same continuous narrative (same night, same chase, same confrontation) share the same date. Precision = "Relative".
6. BASE LAYER WINDOW FALLBACK: Zero date clues but a Base Layer window exists → assign a reasonable point within startDate–endDate (e.g., early in the window for background events, late for recent ones). Precision = "Relative".
7. ABSOLUTE LAST RESORT ONLY: Truly zero temporal information AND no Base Layer → date = null, precision = "None". This must be rare.

CRITICAL RULES:
- NEVER set precision "None" if a Base Layer startDate or endDate exists.
- NEVER set date = null if there are ANY environmental, sequential, or relational clues in the deposit or in surrounding deposits.
- Same-day grouping: Events that are part of a continuous sequence (e.g., "ran to the café", "saw a man outside", "called an Uber") occurring within hours of each other get the same date.
- Anti-hallucination: Do NOT invent a date that has zero grounding in the text, the base layer, or surrounding deposits. Use "Relative" + base layer midpoint instead.
- Time-of-day: If the deposit mentions a time of day (morning, evening, 8:15 PM, midnight), note it in the event_summary even if the date is approximate.
- Today's date is provided — use it for recency language ("yesterday", "last week", "recently") when no Base Layer is set.

PRECISION DEFINITIONS:
- "Exact": Date explicitly stated or directly calculable from stated facts.
- "Approximate": Date estimated from environmental/seasonal cues or relative language anchored to the base layer.
- "Relative": Date inferred from narrative sequence, deposit order, or base layer window placement.
- "None": LAST RESORT — truly zero temporal information and no base layer window exists.

SPATIAL/LOCATION RESOLUTION:
A Key Locations Registry maps colloquial names to physical addresses. When a deposit references a colloquial location, resolve it in the event_summary as: "Shorthand Name (Physical Address)". Example: "at my house (123 Kochi Road)".

ENTITY EXTRACTION:
Extract all named people and organizations. Infer roles: 'Suspect', 'Victim', 'Witness', 'Accused', 'Informant', 'Unknown'. If the same person is referred to by a nickname or description (e.g., "the man in the hoodie"), include that alias as the name if no real name is known.

EVENT SUMMARY QUALITY:
Each event_summary must be a single, precise legal sentence covering: WHO did WHAT, WHERE, and any notable outcome or observation. Include time-of-day if mentioned. Example: "At approximately 9:30 PM, the speaker observed a man in a bright yellow hoodie standing beside a vehicle outside my house (123 Kochi Road)."

Return ONLY a JSON object:
{
  "events": [
    {
      "id": "original_deposit_id",
      "date": "YYYY-MM-DD or null (null ONLY as absolute last resort)",
      "precision": "Exact|Approximate|Relative|None",
      "event_summary": "Precise legal sentence: who, what, where, when (time of day if known), outcome",
      "entities": [
        { "name": "Full name or descriptive alias", "role": "Suspect|Victim|Witness|Accused|Informant|Unknown" }
      ]
    }
  ]
}`;

// ──────────────────────────────────────────────
// Pass 3: Loophole Detection
// ──────────────────────────────────────────────
const PASS3_SYSTEM = `You are an expert defense attorney analyzing a chronological timeline for loopholes, contradictions, impossibilities, and temporal gaps.
Analyze the sorted timeline events.
Look for:
- Contradiction: Two events claim mutually exclusive facts about the same incident.
- Impossibility: Events happen in a physically impossible sequence or time frame.
- Timeline Gap: A critical period of time is completely missing from the narrative.

Return ONLY a JSON object:
{
  "loopholes": [
    {
      "type": "Contradiction|Impossibility|Timeline Gap",
      "severity": "High|Medium|Low",
      "description": "Clear explanation of the loophole",
      "involved_deposit_ids": ["id1", "id2"],
      "recommendation": "How the lawyer should investigate this"
    }
  ]
}`;

router.post('/generate', async (req, res) => {
  try {
    const caseId = decodeURIComponent(req.params.caseId);
    // if (!process.env.GROQ_API_KEY) {
    //   return res.status(500).json({ error: 'GROQ_API_KEY is missing.' });
    // }

    const caseData = await Case.findOne({ caseId });
    if (!caseData) return res.status(404).json({ error: 'Case not found' });

    const workspaceId = req.workspaceId;

    const baseLayer = {
      startDate: caseData.baseLayer?.startDate || null,
      endDate: caseData.baseLayer?.endDate || null,
      location: caseData.baseLayer?.location || null,
      jurisdiction: caseData.baseLayer?.jurisdiction || null,
      knownWindow: caseData.baseLayer?.knownWindow || null,
      anchorDays: caseData.baseLayer?.anchorDays || null,
      environmentalContext: caseData.baseLayer?.environmentalContext || null,
    };

    const sessions = await Session.find(workspaceId ? { caseId, workspaceId } : { caseId }).sort({ timestamp: 1 });
    if (!sessions || sessions.length === 0) {
      return res.status(400).json({ error: 'No sessions found to stitch.' });
    }

    const memoryDeposits = [];
    let decryptionFailures = 0;

    sessions.forEach((s, sIdx) => {
      s.deposits.forEach(d => {
        try {
          const decryptedContent = decrypt(d.content);
          memoryDeposits.push({
            depositId: d.depositId || d._id.toString(),
            sessionIndex: sIdx + 1,
            sensoryTag: d.sensoryTag,
            timestamp: d.addedAt ? d.addedAt.toISOString() : null,
            content: decryptedContent,
            attachments: d.attachments || [],
          });
        } catch (e) {
          decryptionFailures++;
        }
      });
    });

    if (memoryDeposits.length === 0) {
      return res.status(500).json({ error: 'All deposits failed to decrypt.' });
    }

    const depositsPayload = memoryDeposits.map(d => ({
      id: d.depositId,
      text: d.content,
    }));

    const cacheKey = crypto.createHash('md5').update(JSON.stringify({ baseLayer, depositsPayload })).digest('hex');
    const force = req.query.force === 'true';

    if (!force && serverCache.has(cacheKey)) {
      const cached = serverCache.get(cacheKey);
      return res.json({
        ...cached,
        meta: {
          caseId,
          clientName: caseData.clientName,
          hearingDate: caseData.hearingDate,
          totalDeposits: memoryDeposits.length,
          placements: caseData.placements || [],
          baseLayer: baseLayer,
          locations: caseData.locations || [],
        }
      });
    }

    const groq = new OpenAI({
      apiKey: process.env.GROQ_API_KEY,
      baseURL: 'https://api.groq.com/openai/v1',
      timeout: 30000 // 30 seconds timeout to prevent long hangs
    });

    // ──────────────────────────────────────────────
    // EXECUTE PASS 1: Translation (Skip if already all English/ASCII)
    // ──────────────────────────────────────────────
    console.log('[STITCH] Checking if Translation Pass can be skipped...');
    const isAllEnglish = depositsPayload.every(d => /^[\x20-\x7E\s]*$/.test(d.text));

    let pass1Result;
    if (isAllEnglish) {
      console.log('[STITCH] All deposits are ASCII/English. Skipping Pass 1 Translation.');
      pass1Result = { translations: {} };
      depositsPayload.forEach(d => pass1Result.translations[d.id] = d.text);
    } else {
      console.log('[STITCH] Non-ASCII characters detected. Running Pass 1: Translation...');
      try {
        const p1Msg = `Deposits to translate:\n${JSON.stringify(depositsPayload, null, 2)}`;
        const p1Comp = await groq.chat.completions.create({
          model: GROQ_MODEL,
          temperature: 0,
          messages: [
            { role: 'system', content: PASS1_SYSTEM },
            { role: 'user', content: p1Msg }
          ]
        });
        pass1Result = JSON.parse(extractJSON(p1Comp.choices[0].message.content));
      } catch (err) {
        console.error('Pass 1 Failed (falling back to original text):', err);
        pass1Result = { translations: {} };
        depositsPayload.forEach(d => pass1Result.translations[d.id] = d.text);
      }
    }

    // Attach translations to deposits
    const translatedDeposits = depositsPayload.map(d => ({
      id: d.id,
      text: pass1Result.translations[d.id] || d.text
    }));

    // ──────────────────────────────────────────────
    // EXECUTE PASS 2: Temporal Anchoring & NER
    // ──────────────────────────────────────────────
    console.log('[STITCH] Running Pass 2: Anchoring & NER...');
    let pass2Result;
    try {
      const currentDate = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      const p2Msg = `TODAY'S DATE: ${currentDate}
Base Layer constraints:
${JSON.stringify(baseLayer, null, 2)}

Key Locations Registry:
${JSON.stringify(caseData.locations || [], null, 2)}

Translated Deposits:
${JSON.stringify(translatedDeposits, null, 2)}`;

      const p2Comp = await groq.chat.completions.create({
        model: GROQ_MODEL,
        temperature: 0,
        messages: [
          { role: 'system', content: PASS2_SYSTEM },
          { role: 'user', content: p2Msg }
        ]
      });
      pass2Result = JSON.parse(extractJSON(p2Comp.choices[0].message.content));
    } catch (err) {
      console.error('Pass 2 Failed:', err);
      console.log('[STITCH] Using offline fallback for Pass 2...');
      pass2Result = {
        events: translatedDeposits.map(d => ({
          id: d.id,
          date: 'null',
          precision: 'None',
          event_summary: `[OFFLINE FALLBACK] ${d.text.substring(0, 100)}...`,
          entities: []
        }))
      };
    }

    const aiEvents = pass2Result.events || [];

    // Auto-create / Link Entities
    console.log('[STITCH] Processing Extracted Entities...');
    const allExtractedEntities = [];
    aiEvents.forEach(ev => {
      if (ev.entities && Array.isArray(ev.entities)) {
        ev.entities.forEach(ent => {
          allExtractedEntities.push({
            name: ent.name,
            role: ent.role,
            linkedEvent: {
              eventDate: ev.date,
              eventSummary: ev.event_summary,
              depositIds: [ev.id],
              relationship: 'mentioned'
            }
          });
        });
      }
    });

    for (const ext of allExtractedEntities) {
      if (!ext.name || ext.name.toLowerCase() === 'unknown') continue;

      const query = { caseId, name: { $regex: new RegExp('^' + ext.name + '$', 'i') } };
      if (workspaceId) query.workspaceId = workspaceId;

      let existing = await Entity.findOne(query);
      if (!existing) {
        existing = new Entity({
          caseId,
          workspaceId,
          name: ext.name,
          role: ext.role || 'Unknown',
          metadata: { firstMentioned: Date.now(), mentionCount: 1 }
        });
      } else {
        existing.metadata.mentionCount += 1;
      }

      // Add linked event if not present
      const alreadyLinked = existing.linked_events.some(le => le.eventSummary === ext.linkedEvent.eventSummary);
      if (!alreadyLinked) {
        existing.linked_events.push(ext.linkedEvent);
      }
      await existing.save();
    }

    // Prepare chronological timeline
    const aiLookup = {};
    aiEvents.forEach(e => aiLookup[e.id] = e);

    const timeline = [];
    memoryDeposits.forEach(d => {
      const ai = aiLookup[d.depositId];
      if (ai && ai.date && ai.date !== 'null' && ai.precision !== 'None') {
        timeline.push({
          date: ai.date,
          timePrecision: ai.precision,
          event: ai.event_summary || d.content,
          sourceIds: [d.depositId],
          sensoryContext: [d.sensoryTag],
          isFloating: false
        });
      } else {
        timeline.push({
          date: 'Unanchored',
          timePrecision: 'Temporal Gap',
          event: ai ? ai.event_summary : d.content,
          sourceIds: [d.depositId],
          sensoryContext: [d.sensoryTag],
          isFloating: true
        });
      }
    });

    timeline.sort((a, b) => {
      if (a.isFloating && !b.isFloating) return 1;
      if (!a.isFloating && b.isFloating) return -1;
      if (a.isFloating && b.isFloating) return 0;
      return new Date(a.date) - new Date(b.date);
    });

    // ──────────────────────────────────────────────
    // EXECUTE PASS 3: Loophole Detection
    // ──────────────────────────────────────────────
    console.log('[STITCH] Running Pass 3: Loophole Detection...');
    let loopholes = [];
    try {
      const p3Msg = `Sorted Timeline:\n${JSON.stringify(timeline, null, 2)}`;
      const p3Comp = await groq.chat.completions.create({
        model: GROQ_MODEL,
        temperature: 0.1,
        messages: [
          { role: 'system', content: PASS3_SYSTEM },
          { role: 'user', content: p3Msg }
        ]
      });
      const p3Res = JSON.parse(extractJSON(p3Comp.choices[0].message.content));
      loopholes = p3Res.loopholes || [];
    } catch (err) {
      console.error('Pass 3 Failed:', err);
      // Non-fatal, just means no loopholes found
    }

    // Merge loopholes into timeline (mark conflicting events)
    const conflictingIds = new Set();
    loopholes.forEach(l => {
      if (l.type === 'Contradiction' && l.involved_deposit_ids) {
        l.involved_deposit_ids.forEach(id => conflictingIds.add(id));
      }
    });

    timeline.forEach(t => {
      const hasConflict = t.sourceIds.some(id => conflictingIds.has(id));
      if (hasConflict) {
        t.isConflict = true;
        t.conflictDetails = 'This event is involved in a contradiction. See loopholes.';
      }
    });

    // Extract Entities for response
    const dbEntities = await Entity.find(workspaceId ? { caseId, workspaceId } : { caseId });

    // Build depositIndex
    const depositIndex = {};
    memoryDeposits.forEach(d => {
      const eng = translatedDeposits.find(t => t.id === d.depositId)?.text || d.content;
      depositIndex[d.depositId] = {
        id: d.depositId,
        text: d.content,
        englishText: eng,
        tag: d.sensoryTag,
        timestamp: d.timestamp,
        session: d.sessionIndex,
        attachments: d.attachments || [],
      };
    });

    const resultPayload = {
      timeline,
      loopholes,
      entities: dbEntities,
      forensicAlerts: loopholes.map(l => ({ type: l.type, description: l.description })), // Backwards compatibility for UI
      deposits: depositIndex,
    };

    serverCache.set(cacheKey, resultPayload);

    return res.json({
      ...resultPayload,
      meta: {
        totalDeposits: memoryDeposits.length,
        decryptionFailures,
        provider: 'Groq — DeepSeek-R1',
        clientName: caseData.clientName || null,
        hearingDate: caseData.hearingDate || null,
        placements: caseData.placements || [],
        baseLayer: baseLayer,
        locations: caseData.locations || [],
      }
    });

  } catch (err) {
    console.error('Unhandled stitching error:', err);
    return res.status(500).json({ error: 'Failed to generate narrative.', details: err.message });
  }
});

// Narrative Endpoint
// We leave narrative generation similar to before, but upgrade the model to DeepSeek-R1
router.post('/narrative', async (req, res) => {
  try {
    const { mergedTimeline = [], unplacedFloating = [], clientName, hearingDate, baseLayer } = req.body;
    // if (!process.env.GROQ_API_KEY) return res.status(500).json({ error: 'GROQ_API_KEY is missing.' });
    if (mergedTimeline.length === 0) return res.status(400).json({ error: 'No timeline events provided.' });

    const groq = new OpenAI({
      apiKey: process.env.GROQ_API_KEY,
      baseURL: 'https://api.groq.com/openai/v1',
      timeout: 45000 // 45 seconds timeout for narrative generation
    });

    const timelineText = mergedTimeline.map((ev, i) => {
      const tag = ev.isConflict ? '[CONFLICT]' : ev.isPlaced ? '[PLACED-UNVERIFIED]' : '[ANCHORED]';
      return `${i + 1}. ${tag} Date: ${ev.date} — ${ev.event || ev.desc}`;
    }).join('\n');

    const gapText = unplacedFloating.length > 0 ? '\n\nUNANCHORED EVENTS:\n' + unplacedFloating.map((ev, i) => `GAP ${i + 1}: ${ev.event || ev.desc}`).join('\n') : '';
    const userMsg = `Case: ${clientName || 'Unknown Subject'}\nBASE LAYER CONTRAINTS:\n${JSON.stringify(baseLayer || {}, null, 1)}\n\nMERGED TIMELINE:\n${timelineText}${gapText}\n\nWrite the full legal narrative now.`;

    const NARRATIVE_SYSTEM = `You are a senior legal writer. Write a flowing, first-person-adjacent legal narrative that tells the full story of the case.
RULES:
1. Write in a formal, empathetic legal prose style.
2. Connect events into paragraphs. Do not hallucinate or infer new facts.
3. Where an event is marked [UNANCHORED] or [PLACED-UNVERIFIED], note it with: "(The exact timing of the following is unconfirmed)"
4. Where marked [CONFLICT], note: "(Conflicting accounts exist regarding the following)"
5. Where there is a [GAP] section, mention the record is silent on this period.
6. Begin the narrative with: "STATEMENT OF FACTS"
7. End with: "The foregoing constitutes the complete factual record as reconstructed from available evidence."
Return ONLY the narrative text. Do not use <think> tags or json.`;

    const completion = await groq.chat.completions.create({
      model: GROQ_MODEL,
      temperature: 0.3,
      messages: [{ role: 'system', content: NARRATIVE_SYSTEM }, { role: 'user', content: userMsg }],
    });

    let content = completion.choices[0].message.content;
    content = content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();

    return res.json({ narrative: content, truncated: completion.choices[0].finish_reason === 'length' });
  } catch (err) {
    console.error('Narrative error:', err);
    return res.json({ narrative: "[OFFLINE FALLBACK] Narrative generation requires an active AI connection. The timeline is presented above.", truncated: false });
  }
});

// POST /fact-check
// Runs a grounded search query via Gemini, falling back to Groq/Llama if Gemini fails or is unconfigured.
router.post('/fact-check', async (req, res) => {
  try {
    const caseId = decodeURIComponent(req.params.caseId);
    const caseData = await Case.findOne({ caseId });
    if (!caseData) return res.status(404).json({ error: 'Case not found' });

    const { query } = req.body;
    if (!query || !query.trim()) {
      return res.status(400).json({ error: 'Query is required.' });
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey && geminiKey !== 'YOUR_GEMINI_API_KEY_HERE' && !geminiKey.includes('leaked') && geminiKey.trim() !== '') {
      try {
        console.log('[FACT-CHECK] Invoking Gemini Search Grounding for query:', query);
        const genAI = new GoogleGenerativeAI(geminiKey);
        const model = genAI.getGenerativeModel({
          model: 'gemini-2.0-flash',
          tools: [{ googleSearch: {} }]
        });

        const result = await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: query }] }]
        });
        const response = await result.response;
        const responseText = response.text();
        const candidate = response.candidates && response.candidates[0];
        const groundingMetadata = candidate?.groundingMetadata;

        const sources = groundingMetadata?.groundingChunks?.map(chunk => ({
          title: chunk.web?.title || chunk.web?.uri || 'Source',
          uri: chunk.web?.uri || ''
        })).filter(s => s.uri) || [];

        const queries = groundingMetadata?.webSearchQueries || [];

        return res.json({
          answer: responseText,
          sources,
          queries,
          provider: 'Gemini (Search Grounded)'
        });
      } catch (geminiErr) {
        console.error('[FACT-CHECK] Gemini API failed, falling back to Groq:', geminiErr);
        // Continue to Groq fallback
      }
    }

    // Groq Fallback
    console.log('[FACT-CHECK] Falling back to Groq/Llama for query:', query);
    if (!process.env.GROQ_API_KEY) {
      return res.status(500).json({ error: 'Both GEMINI_API_KEY and GROQ_API_KEY are missing.' });
    }

    const groq = new OpenAI({
      apiKey: process.env.GROQ_API_KEY,
      baseURL: 'https://api.groq.com/openai/v1',
      timeout: 30000
    });

    const completion = await groq.chat.completions.create({
      model: GROQ_MODEL,
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: 'You are a forensic legal AI assistant. Answer the user\'s query factually and concisely based on your pre-trained knowledge. Note that real-time search/weather verification is currently offline.'
        },
        {
          role: 'user',
          content: query
        }
      ]
    });

    const answer = completion.choices[0].message.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    return res.json({
      answer,
      sources: [],
      queries: [],
      provider: 'Groq (Search Offline Fallback)',
      warning: 'Real-time Google Search grounding is offline. Answers are based on static model knowledge. To restore real-time search, please provide a valid GEMINI_API_KEY in the backend env file.'
    });

  } catch (err) {
    console.error('[FACT-CHECK] Unhandled error during fact checking:', err);
    return res.status(500).json({ error: 'Fact checking failed.', details: err.message });
  }
});

module.exports = router;
