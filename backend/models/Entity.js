const mongoose = require('mongoose');

const EntitySchema = new mongoose.Schema({
  caseId:       { type: String, required: true, index: true },
  workspaceId:  { type: String }, // For future SaaS multi-tenancy
  name:         { type: String, required: true },
  aliases:      [{ type: String }],
  role:         { 
    type: String, 
    enum: ['Suspect', 'Victim', 'Witness', 'Accused', 'Informant', 'Unknown'],
    default: 'Unknown'
  },
  tags:         [{ type: String }],
  attorney_notes: { type: String, default: '' },
  ai_reviews:   [{
    reviewType: { type: String }, // e.g., behavioral_pattern, contradiction, timeline_gap
    content:    { type: String },
    confidence: { type: Number },
    generatedAt: { type: Date, default: Date.now }
  }],
  linked_events: [{
    eventDate:    { type: String },
    eventSummary: { type: String },
    depositIds:   [{ type: String }],
    relationship: { type: String } // e.g., present, mentioned, accused, witness
  }],
  isRedFlagged: { type: Boolean, default: false },
  pastHistory:  { type: String, default: '' },
  relationships: [{
    relatedEntityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entity', required: true },
    relationType:    { type: String, required: true } // e.g., "Brother of", "Employer of", "Partner of"
  }],
  metadata: {
    firstMentioned: { type: Date },
    mentionCount:   { type: Number, default: 0 },
    depositsReferenced: [{ type: String }]
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Update the updatedAt timestamp before saving
EntitySchema.pre('save', function() {
  this.updatedAt = Date.now();
});

module.exports = mongoose.model('Entity', EntitySchema);
