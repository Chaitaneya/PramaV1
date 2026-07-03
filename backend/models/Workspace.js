const mongoose = require('mongoose');

const WorkspaceSchema = new mongoose.Schema({
  workspaceId:  { type: String, required: true, unique: true }, // e.g. "delhi-ngo-01"
  name:         { type: String, required: true },
  type:         { type: String, enum: ['NGO', 'LawFirm', 'Government', 'Independent'], default: 'Independent' },
  createdAt:    { type: Date, default: Date.now },
  updatedAt:    { type: Date, default: Date.now }
});

WorkspaceSchema.pre('save', function() {
  this.updatedAt = Date.now();
});

module.exports = mongoose.model('Workspace', WorkspaceSchema);
