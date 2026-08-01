const express = require('express');
const router = express.Router({ mergeParams: true });
const TimelineTheory = require('../models/TimelineTheory');
const Case = require('../models/Case');

const checkCaseExists = async (req, res, next) => {
  try {
    const caseObj = await Case.findOne({ caseId: req.params.caseId });
    if (!caseObj) return res.status(404).json({ error: 'Case not found' });
    req.caseObj = caseObj;
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

router.use(checkCaseExists);

// GET /api/cases/:caseId/theories
router.get('/', async (req, res) => {
  try {
    const query = { caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    const theories = await TimelineTheory.find(query).sort({ updatedAt: -1 });
    res.json(theories);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/cases/:caseId/theories/:theoryId
router.get('/:theoryId', async (req, res) => {
  try {
    const query = { _id: req.params.theoryId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    const theory = await TimelineTheory.findOne(query);
    if (!theory) return res.status(404).json({ error: 'Theory not found' });
    res.json(theory);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/cases/:caseId/theories
router.post('/', async (req, res) => {
  try {
    const theoryData = { ...req.body, caseId: req.params.caseId };
    if (req.workspaceId) theoryData.workspaceId = req.workspaceId;

    const newTheory = new TimelineTheory(theoryData);
    const saved = await newTheory.save();
    res.status(201).json(saved);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/cases/:caseId/theories/:theoryId
router.put('/:theoryId', async (req, res) => {
  try {
    const query = { _id: req.params.theoryId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    delete req.body.caseId;
    delete req.body.workspaceId;

    const updated = await TimelineTheory.findOneAndUpdate(
      query,
      { $set: req.body },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ error: 'Theory not found' });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/cases/:caseId/theories/:theoryId
router.delete('/:theoryId', async (req, res) => {
  try {
    const query = { _id: req.params.theoryId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    const deleted = await TimelineTheory.findOneAndDelete(query);
    if (!deleted) return res.status(404).json({ error: 'Theory not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
