const express = require('express');
const router = express.Router({ mergeParams: true }); // mergeParams to access :caseId
const Entity = require('../models/Entity');
const Case = require('../models/Case');

// Middleware to check if case exists
const checkCaseExists = async (req, res, next) => {
  try {
    // caseId can be the string ID or ObjectId, depending on how it's queried.
    // The existing schema uses `caseId: String` as a unique identifier.
    const caseObj = await Case.findOne({ caseId: req.params.caseId });
    if (!caseObj) {
      return res.status(404).json({ error: 'Case not found' });
    }
    req.caseObj = caseObj;
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

router.use(checkCaseExists);

// GET /api/cases/:caseId/entities - List all entities for a case
router.get('/', async (req, res) => {
  try {
    const query = { caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;
    
    const entities = await Entity.find(query)
      .populate('relationships.relatedEntityId', 'name role isRedFlagged')
      .sort({ updatedAt: -1 });
    res.json(entities);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/cases/:caseId/entities/:entityId - Get single entity
router.get('/:entityId', async (req, res) => {
  try {
    const query = { _id: req.params.entityId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    const entity = await Entity.findOne(query)
      .populate('relationships.relatedEntityId', 'name role isRedFlagged');
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    res.json(entity);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/cases/:caseId/entities - Create entity manually
router.post('/', async (req, res) => {
  try {
    const entityData = {
      ...req.body,
      caseId: req.params.caseId,
    };
    if (req.workspaceId) entityData.workspaceId = req.workspaceId;

    const newEntity = new Entity(entityData);
    const saved = await newEntity.save();
    res.status(201).json(saved);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/cases/:caseId/entities/:entityId - Update role, tags, notes
router.put('/:entityId', async (req, res) => {
  try {
    const query = { _id: req.params.entityId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    // Disallow overriding caseId or workspaceId via PUT
    delete req.body.caseId;
    delete req.body.workspaceId;

    const updated = await Entity.findOneAndUpdate(
      query,
      { $set: req.body },
      { new: true, runValidators: true }
    ).populate('relationships.relatedEntityId', 'name role isRedFlagged');
    if (!updated) return res.status(404).json({ error: 'Entity not found' });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/cases/:caseId/entities/:entityId - Remove entity
router.delete('/:entityId', async (req, res) => {
  try {
    const query = { _id: req.params.entityId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    const deleted = await Entity.findOneAndDelete(query);
    if (!deleted) return res.status(404).json({ error: 'Entity not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/cases/:caseId/entities/:entityId/review - Add an AI review to entity
router.post('/:entityId/review', async (req, res) => {
  try {
    const { reviewType, content, confidence } = req.body;
    
    if (!reviewType || !content) {
      return res.status(400).json({ error: 'reviewType and content are required' });
    }

    const query = { _id: req.params.entityId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    const entity = await Entity.findOneAndUpdate(
      query,
      { 
        $push: { 
          ai_reviews: {
            reviewType,
            content,
            confidence: confidence || 0,
            generatedAt: Date.now()
          }
        }
      },
      { new: true }
    );

    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    res.json(entity);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/cases/:caseId/entities/:entityId/link - Link/unlink timeline events
router.put('/:entityId/link', async (req, res) => {
  try {
    const { action, eventData } = req.body; // action: 'add' or 'remove'
    // eventData expects: { eventDate, eventSummary, depositIds, relationship }

    const query = { _id: req.params.entityId, caseId: req.params.caseId };
    if (req.workspaceId) query.workspaceId = req.workspaceId;

    let updateObj = {};
    if (action === 'add') {
      updateObj = { $push: { linked_events: eventData } };
    } else if (action === 'remove') {
      // Assumes removing by exact eventSummary or depositIds could be tricky, using a simpler pull matching eventSummary for now
      updateObj = { $pull: { linked_events: { eventSummary: eventData.eventSummary } } };
    } else {
      return res.status(400).json({ error: 'Invalid action. Use "add" or "remove".' });
    }

    const entity = await Entity.findOneAndUpdate(query, updateObj, { new: true });
    if (!entity) return res.status(404).json({ error: 'Entity not found' });
    res.json(entity);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
