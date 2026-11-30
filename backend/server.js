require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const moduleRouter = require('./services/ModuleRouter');
const programService = require('./services/ProgramService');
const programDataImporter = require('./services/ProgramDataImporter');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// =================================================================
// Main chat endpoint
// =================================================================
app.post('/api/chat', async (req, res) => {
  const { message } = req.body;
  if (!message || !message.trim()) {
    return res.status(400).json({ reply: 'Please enter a question.' });
  }

  try {
    // 1. Send message to Rasa NLU (/model/parse)
    const rasaRes = await fetch(process.env.RASA_PARSE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: message })
    });

    if (!rasaRes.ok) {
      throw new Error('RASA_UNAVAILABLE');
    }

    const nluResult = await rasaRes.json();

    // 2. Route via ModuleRouter -> ProgramService / Related Modules
    const responsePayload = await moduleRouter.route(nluResult, message);
    return res.json(responsePayload);
  } catch (err) {
    console.error('Chat error:', err.message);

    // Graceful fallback when MySQL or Rasa is down (TC09)
    if (
      err.code &&
      (err.code.startsWith('ER_') ||
        err.code === 'ECONNREFUSED' ||
        err.code === 'PROTOCOL_CONNECTION_LOST')
    ) {
      return res.status(503).json({
        type: 'service_unavailable',
        reply:
          'The program database is temporarily unavailable. Please try again shortly or visit the official UTAR website.'
      });
    }

    return res.status(503).json({
      type: 'service_unavailable',
      reply:
        'The chatbot language service is currently unreachable. Please try again in a moment.'
    });
  }
});

// =================================================================
// Direct comparison endpoint (called from the UI comparison pane)
// =================================================================
app.post('/api/programs/compare', async (req, res) => {
  try {
    const { programIds } = req.body;
    const all = await programService.searchPrograms({});
    const selected = all.filter((p) => programIds.includes(p.program_id));
    res.json({ programs: selected });
  } catch (err) {
    res
      .status(503)
      .json({ reply: 'Unable to load comparison right now because the database is unavailable.' });
  }
});

// =================================================================
// Admin endpoint – update verified records without retraining (TC10)
// =================================================================
app.put('/api/admin/programs/:id', async (req, res) => {
  try {
    const result = await programDataImporter.updateProgramRecord(req.params.id, req.body);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// =================================================================
// Start server
// =================================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(`Admission Chatbot backend running on http://localhost:${PORT}`)
);
