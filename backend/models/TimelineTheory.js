const mongoose = require('mongoose');

const TimelineTheorySchema = new mongoose.Schema({
  caseId:       { type: String, required: true, index: true },
  workspaceId:  { type: String },
  name:         { type: String, required: true },
  description:  { type: String },
  events: [{
    depositId:  { type: String },
    date:       { type: String },
    position:   { type: Number },
    isPlaced:   { type: Boolean, default: false },
    notes:      { type: String },
    isFloating: { type: Boolean, default: false },
    eventSummary: { type: String }
  }],
  entityLinks: [{
    entityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Entity' },
    eventIndex: { type: Number },
    relationship: { type: String }
  }],
  isLocked:    { type: Boolean, default: false },
  createdBy:   { type: String, default: 'System' },
  createdAt:   { type: Date, default: Date.now },
  updatedAt:   { type: Date, default: Date.now }
});

TimelineTheorySchema.pre('save', function() {
  this.updatedAt = Date.now();
});

module.exports = mongoose.model('TimelineTheory', TimelineTheorySchema);
