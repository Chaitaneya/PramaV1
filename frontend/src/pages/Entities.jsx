import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import apiClient from '../api';
import Shell from '../components/Shell';
import { useLanguage } from '../i18n';

export default function Entities() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { lang, t } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [entities, setEntities] = useState([]);
  const [selectedEntityId, setSelectedEntityId] = useState(null);
  
  // Search & Filters
  const [search, setSearch] = useState('');
  const [showRedFlaggedOnly, setShowRedFlaggedOnly] = useState(false);

  // Edit fields for active entity
  const [role, setRole] = useState('Unknown');
  const [pastHistory, setPastHistory] = useState('');
  const [attorneyNotes, setAttorneyNotes] = useState('');
  const [isRedFlagged, setIsRedFlagged] = useState(false);
  const [tagsInput, setTagsInput] = useState('');
  
  // Relationship form fields
  const [relTargetId, setRelTargetId] = useState('');
  const [relType, setRelType] = useState('');

  // Interactive SVG nodes position state
  const [positions, setPositions] = useState({});
  const [draggingNode, setDraggingNode] = useState(null);
  const svgRef = useRef(null);

  // Load entities
  const loadEntities = async (selectId = null) => {
    try {
      const res = await apiClient.get(`/api/cases/${encodeURIComponent(id)}/entities`);
      setEntities(res.data);
      
      if (res.data.length > 0) {
        const activeId = selectId || res.data[0]._id;
        setSelectedEntityId(activeId);
        const active = res.data.find(e => e._id === activeId);
        if (active) {
          setRole(active.role || 'Unknown');
          setPastHistory(active.pastHistory || '');
          setAttorneyNotes(active.attorney_notes || '');
          setIsRedFlagged(active.isRedFlagged || false);
          setTagsInput(active.tags ? active.tags.join(', ') : '');
        }
      }
      
      // Initialize SVG positions if not already defined
      setPositions(prev => {
        const nextPos = { ...prev };
        res.data.forEach((e, index) => {
          if (!nextPos[e._id]) {
            // Distribute in a circle layout initially
            const angle = (index / res.data.length) * 2 * Math.PI;
            nextPos[e._id] = {
              x: 200 + Math.cos(angle) * 120,
              y: 200 + Math.sin(angle) * 120
            };
          }
        });
        return nextPos;
      });
      
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEntities();
  }, [id]);

  const selectEntity = (entity) => {
    setSelectedEntityId(entity._id);
    setRole(entity.role || 'Unknown');
    setPastHistory(entity.pastHistory || '');
    setAttorneyNotes(entity.attorney_notes || '');
    setIsRedFlagged(entity.isRedFlagged || false);
    setTagsInput(entity.tags ? entity.tags.join(', ') : '');
    setRelTargetId('');
    setRelType('');
  };

  const handleSaveProfile = async () => {
    const tagsArray = tagsInput.split(',').map(t => t.trim()).filter(Boolean);
    try {
      const res = await apiClient.put(`/api/cases/${encodeURIComponent(id)}/entities/${selectedEntityId}`, {
        role,
        pastHistory,
        attorney_notes: attorneyNotes,
        isRedFlagged,
        tags: tagsArray
      });
      
      // Update local state
      setEntities(entities.map(e => e._id === selectedEntityId ? res.data : e));
      alert('Profile updated successfully!');
    } catch (err) {
      console.error(err);
      alert('Failed to update profile.');
    }
  };

  const handleAddRelationship = async (e) => {
    e.preventDefault();
    if (!relTargetId || !relType) return;

    const currentEntity = entities.find(e => e._id === selectedEntityId);
    if (!currentEntity) return;

    // Build the updated relationships array
    const updatedRels = [
      ...(currentEntity.relationships || []).map(r => ({
        relatedEntityId: r.relatedEntityId._id || r.relatedEntityId,
        relationType: r.relationType
      })),
      { relatedEntityId: relTargetId, relationType: relType }
    ];

    try {
      const res = await apiClient.put(`/api/cases/${encodeURIComponent(id)}/entities/${selectedEntityId}`, {
        relationships: updatedRels
      });
      
      // Update local state
      setEntities(entities.map(ent => ent._id === selectedEntityId ? res.data : ent));
      setRelTargetId('');
      setRelType('');
      alert('Relationship added!');
    } catch (err) {
      console.error(err);
      alert('Failed to add relationship.');
    }
  };

  const handleRemoveRelationship = async (targetId) => {
    const currentEntity = entities.find(e => e._id === selectedEntityId);
    if (!currentEntity) return;

    const updatedRels = (currentEntity.relationships || [])
      .filter(r => (r.relatedEntityId._id || r.relatedEntityId) !== targetId)
      .map(r => ({
        relatedEntityId: r.relatedEntityId._id || r.relatedEntityId,
        relationType: r.relationType
      }));

    try {
      const res = await apiClient.put(`/api/cases/${encodeURIComponent(id)}/entities/${selectedEntityId}`, {
        relationships: updatedRels
      });
      setEntities(entities.map(ent => ent._id === selectedEntityId ? res.data : ent));
      alert('Relationship removed.');
    } catch (err) {
      console.error(err);
      alert('Failed to remove relationship.');
    }
  };

  const handleCreateManualEntity = async () => {
    const name = prompt('Enter new character name:');
    if (!name) return;
    try {
      const res = await apiClient.post(`/api/cases/${encodeURIComponent(id)}/entities`, {
        name,
        role: 'Unknown'
      });
      setEntities([res.data, ...entities]);
      selectEntity(res.data);
    } catch (err) {
      console.error(err);
      alert('Failed to create character.');
    }
  };

  // SVG Mouse Dragging Handlers
  const handleSvgMouseDown = (entityId, e) => {
    e.preventDefault();
    setDraggingNode(entityId);
  };

  const handleSvgMouseMove = (e) => {
    if (!draggingNode || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    // Bounds check
    const boundedX = Math.max(40, Math.min(rect.width - 40, x));
    const boundedY = Math.max(40, Math.min(rect.height - 40, y));

    setPositions(prev => ({
      ...prev,
      [draggingNode]: { x: boundedX, y: boundedY }
    }));
  };

  const handleSvgMouseUp = () => {
    setDraggingNode(null);
  };

  // Filtered list
  const filteredEntities = entities.filter(ent => {
    const matchesSearch = ent.name.toLowerCase().includes(search.toLowerCase());
    const matchesFlag = showRedFlaggedOnly ? ent.isRedFlagged : true;
    return matchesSearch && matchesFlag;
  });

  const activeEntity = entities.find(e => e._id === selectedEntityId);

  return (
    <Shell>
      <div className="flex flex-col h-full bg-[#F9F8F6]">
        {/* Subheader tabs */}
        <div className="px-5 py-2.5 border-b border-border bg-white flex items-center justify-between shrink-0 z-10">
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-muted font-mono hidden sm:inline truncate max-w-[180px]">{id}</span>
            <span className="text-border hidden sm:inline">·</span>
            <div className="bg-[#F0F0EC] p-0.5 rounded-md flex">
              <button onClick={() => navigate(`/case/${encodeURIComponent(id)}/chronology`)} className="text-[11px] px-3 py-1 rounded text-muted hover:text-slate font-medium transition-colors">
                {t('chronology_tab', 'Chronology')}
              </button>
              <button onClick={() => navigate(`/case/${encodeURIComponent(id)}/narrative`)} className="text-[11px] px-3 py-1 rounded text-muted hover:text-slate font-medium transition-colors">
                {t('narrative_tab', 'Narrative')}
              </button>
              <button className="text-[11px] px-3 py-1 rounded bg-white text-slate font-semibold shadow-sm">
                Entities & Mindmap
              </button>
              <button onClick={() => navigate(`/case/${encodeURIComponent(id)}/fact-check`)} className="text-[11px] px-3 py-1 rounded text-muted hover:text-slate font-medium transition-colors">
                Fact Checker
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button className="px-3 py-1.5 text-xs text-slate bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors" onClick={() => navigate(`/case/${encodeURIComponent(id)}/chronology`)}>
              Exit Case
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center text-sm font-medium text-slate">
            Loading Case Entities...
          </div>
        ) : (
          <div className="flex-1 flex overflow-hidden">
            {/* LEFT PANE: List of Characters */}
            <div className="w-[300px] border-r border-border bg-white flex flex-col shrink-0">
              <div className="p-4 border-b border-border space-y-3">
                <div className="flex justify-between items-center">
                  <h3 className="text-xs font-bold text-slate uppercase tracking-wider">Characters</h3>
                  <button onClick={handleCreateManualEntity} className="text-[10px] bg-[#7A8B7D] hover:bg-[#68776B] text-white px-2.5 py-1 rounded-md font-bold transition-all">
                    + Add Person
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Search characters..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
                />
                <label className="flex items-center gap-2 text-xs font-medium text-slate cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showRedFlaggedOnly}
                    onChange={e => setShowRedFlaggedOnly(e.target.checked)}
                    className="rounded border-slate-300 text-red-500 focus:ring-red-500"
                  />
                  <span>⚠️ Show Red Flagged Only</span>
                </label>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {filteredEntities.map(ent => (
                  <button
                    key={ent._id}
                    onClick={() => selectEntity(ent)}
                    className={`w-full text-left p-3 rounded-xl border flex items-center justify-between transition-all ${
                      selectedEntityId === ent._id
                        ? 'border-[#7A8B7D] bg-slate-50 shadow-sm'
                        : ent.isRedFlagged
                        ? 'border-red-200 bg-red-50 hover:bg-red-100/50'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-[13px] text-slate flex items-center gap-1.5">
                        {ent.name}
                        {ent.isRedFlagged && <span className="text-red-500 text-xs">⚠️</span>}
                      </div>
                      <div className="text-[11px] text-muted font-medium mt-0.5">{ent.role}</div>
                    </div>
                    {ent.tags && ent.tags.length > 0 && (
                      <span className="text-[9px] bg-slate-200 text-slate px-1.5 py-0.5 rounded font-mono">
                        {ent.tags[0]}
                      </span>
                    )}
                  </button>
                ))}
                {filteredEntities.length === 0 && (
                  <div className="text-center text-xs text-muted py-8">No characters found.</div>
                )}
              </div>
            </div>

            {/* MIDDLE PANE: Profile Editor */}
            {activeEntity ? (
              <div className="w-[450px] border-r border-border bg-white flex flex-col shrink-0 overflow-y-auto">
                {/* Profile Header */}
                <div className={`p-6 border-b border-border ${activeEntity.isRedFlagged ? 'bg-red-50/30' : 'bg-slate-50/50'}`}>
                  <div className="flex justify-between items-start">
                    <div>
                      <h2 className="text-lg font-serif font-bold text-slate">{activeEntity.name}</h2>
                      <p className="text-xs text-muted font-mono mt-0.5">ID: {activeEntity._id}</p>
                    </div>
                    {/* Red Flag Switch */}
                    <button
                      onClick={() => {
                        setIsRedFlagged(!isRedFlagged);
                        // Save flag state instantly to keep UI in sync
                        apiClient.put(`/api/cases/${encodeURIComponent(id)}/entities/${selectedEntityId}`, {
                          isRedFlagged: !isRedFlagged
                        }).then(res => setEntities(entities.map(e => e._id === selectedEntityId ? res.data : e)));
                      }}
                      className={`px-3 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase border transition-all ${
                        isRedFlagged
                          ? 'bg-red-500 text-white border-red-500 hover:bg-red-600'
                          : 'bg-white text-slate border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {isRedFlagged ? '⚠️ Red Flagged' : '🏳️ Flag Character'}
                    </button>
                  </div>
                </div>

                {/* Profile Fields */}
                <div className="p-6 space-y-5 flex-1">
                  {/* Role Selection */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-slate uppercase tracking-wider">Role</label>
                    <select
                      value={role}
                      onChange={e => setRole(e.target.value)}
                      className="text-xs border border-slate-200 rounded-lg p-2 focus:outline-none focus:border-slate-400 bg-white"
                    >
                      <option value="Suspect">Suspect</option>
                      <option value="Victim">Victim</option>
                      <option value="Witness">Witness</option>
                      <option value="Accused">Accused</option>
                      <option value="Informant">Informant</option>
                      <option value="Unknown">Unknown</option>
                    </select>
                  </div>

                  {/* Past History */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-slate uppercase tracking-wider">Personal / Past History</label>
                    <textarea
                      value={pastHistory}
                      onChange={e => setPastHistory(e.target.value)}
                      placeholder="Enter notes on character's past cases, accidents, relations, or suspicious timeline gap..."
                      rows={3}
                      className="text-xs border border-slate-200 rounded-lg p-3 focus:outline-none focus:border-slate-400 resize-none"
                    />
                  </div>

                  {/* Attorney Notes */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-slate uppercase tracking-wider">Attorney Notes</label>
                    <textarea
                      value={attorneyNotes}
                      onChange={e => setAttorneyNotes(e.target.value)}
                      placeholder="My personal reviews and strategies for John..."
                      rows={3}
                      className="text-xs border border-slate-200 rounded-lg p-3 focus:outline-none focus:border-slate-400 resize-none"
                    />
                  </div>

                  {/* Tags */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-slate uppercase tracking-wider">Tags (comma separated)</label>
                    <input
                      type="text"
                      value={tagsInput}
                      onChange={e => setTagsInput(e.target.value)}
                      placeholder="e.g. violent, unreliable, bloodRelation"
                      className="text-xs border border-slate-200 rounded-lg p-2.5 focus:outline-none focus:border-slate-400"
                    />
                  </div>

                  <button
                    onClick={handleSaveProfile}
                    className="w-full bg-[#7A8B7D] hover:bg-[#68776B] text-white py-2 rounded-xl text-xs font-bold tracking-wider uppercase transition-all shadow-sm"
                  >
                    Save Profile Changes
                  </button>

                  <hr className="border-slate-100 my-6" />

                  {/* Relationships Sub-section */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-bold text-slate uppercase tracking-wider">Relationships</h3>

                    {/* List Existing Connections */}
                    <div className="space-y-1.5">
                      {activeEntity.relationships && activeEntity.relationships.map(rel => {
                        const target = rel.relatedEntityId;
                        if (!target) return null;
                        return (
                          <div key={target._id} className="flex justify-between items-center bg-slate-50 border border-slate-100 px-3 py-2 rounded-lg text-xs">
                            <span className="font-semibold text-slate">
                              {rel.relationType} <span className="text-[#7A8B7D]">{target.name}</span>
                            </span>
                            <button onClick={() => handleRemoveRelationship(target._id)} className="text-[10px] text-red-500 font-bold hover:underline">
                              Remove
                            </button>
                          </div>
                        );
                      })}
                      {(!activeEntity.relationships || activeEntity.relationships.length === 0) && (
                        <p className="text-xs text-muted italic">No connections established yet.</p>
                      )}
                    </div>

                    {/* Add Relationship Form */}
                    <form onSubmit={handleAddRelationship} className="flex gap-2 items-end bg-slate-50/50 border border-dashed border-slate-200 p-3 rounded-xl">
                      <div className="flex-1 flex flex-col gap-1">
                        <label className="text-[9px] font-bold text-slate uppercase tracking-wider">Relation type</label>
                        <input
                          type="text"
                          placeholder="e.g. Brother of"
                          value={relType}
                          onChange={e => setRelType(e.target.value)}
                          className="text-xs border border-slate-200 rounded px-2 py-1.5 focus:outline-none bg-white"
                          required
                        />
                      </div>
                      <div className="flex-1 flex flex-col gap-1">
                        <label className="text-[9px] font-bold text-slate uppercase tracking-wider">With Entity</label>
                        <select
                          value={relTargetId}
                          onChange={e => setRelTargetId(e.target.value)}
                          className="text-xs border border-slate-200 rounded px-2 py-1.5 focus:outline-none bg-white"
                          required
                        >
                          <option value="">Select Character</option>
                          {entities.filter(ent => ent._id !== selectedEntityId).map(ent => (
                            <option key={ent._id} value={ent._id}>{ent.name}</option>
                          ))}
                        </select>
                      </div>
                      <button type="submit" className="bg-[#7A8B7D] hover:bg-[#68776B] text-white px-3 py-1.5 rounded text-xs font-bold transition-all">
                        Connect
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            ) : (
              <div className="w-[450px] border-r border-border bg-white flex items-center justify-center text-xs text-muted italic">
                Select a character to view details.
              </div>
            )}

            {/* RIGHT PANE: Relationship Tree / Mindmap */}
            <div className="flex-1 bg-[#F9F8F6] p-6 flex flex-col relative overflow-hidden">
              <div className="mb-4">
                <h3 className="text-xs font-bold text-slate uppercase tracking-wider">Relationship mindmap</h3>
                <p className="text-[10px] text-muted mt-0.5">Drag characters to customize layout</p>
              </div>

              <div className="flex-1 bg-white border border-border rounded-2xl relative shadow-sm overflow-hidden select-none">
                <svg
                  ref={svgRef}
                  className="w-full h-full cursor-grab active:cursor-grabbing"
                  onMouseMove={handleSvgMouseMove}
                  onMouseUp={handleSvgMouseUp}
                  onMouseLeave={handleSvgMouseUp}
                >
                  {/* Grid background pattern */}
                  <defs>
                    <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
                      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#F1F0EC" strokeWidth="1" />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#grid)" />

                  {/* Relationship lines */}
                  {entities.map(ent => {
                    const startPos = positions[ent._id];
                    if (!startPos) return null;
                    
                    return (ent.relationships || []).map((rel, idx) => {
                      const targetId = rel.relatedEntityId._id || rel.relatedEntityId;
                      const endPos = positions[targetId];
                      if (!endPos) return null;

                      // Midpoint for relationship label
                      const midX = (startPos.x + endPos.x) / 2;
                      const midY = (startPos.y + endPos.y) / 2;

                      return (
                        <g key={`${ent._id}-rel-${idx}`}>
                          {/* Connection line */}
                          <line
                            x1={startPos.x}
                            y1={startPos.y}
                            x2={endPos.x}
                            y2={endPos.y}
                            stroke="#7A8B7D"
                            strokeWidth="2"
                            strokeDasharray="4 4"
                          />
                          
                          {/* Label Box */}
                          <g transform={`translate(${midX}, ${midY})`}>
                            <rect
                              x="-40"
                              y="-8"
                              width="80"
                              height="16"
                              rx="4"
                              fill="#7A8B7D"
                            />
                            <text
                              textAnchor="middle"
                              alignmentBaseline="middle"
                              fill="#FCFBF9"
                              fontSize="8"
                              fontWeight="bold"
                              y="1"
                            >
                              {rel.relationType}
                            </text>
                          </g>
                        </g>
                      );
                    });
                  })}

                  {/* Render Character Node Cards */}
                  {entities.map(ent => {
                    const pos = positions[ent._id];
                    if (!pos) return null;

                    const active = selectedEntityId === ent._id;
                    const flagged = ent.isRedFlagged;

                    return (
                      <g
                        key={ent._id}
                        transform={`translate(${pos.x}, ${pos.y})`}
                        onMouseDown={(e) => handleSvgMouseDown(ent._id, e)}
                        className="cursor-pointer"
                      >
                        {/* Background Card */}
                        <rect
                          x="-60"
                          y="-24"
                          width="120"
                          height="48"
                          rx="12"
                          fill={active ? '#F0EEE9' : flagged ? '#FEF2F2' : '#FCFBF9'}
                          stroke={active ? '#7A8B7D' : flagged ? '#EF4444' : '#E6E2D8'}
                          strokeWidth={active ? '2.5' : '1.5'}
                          filter="drop-shadow(0px 2px 4px rgba(0,0,0,0.03))"
                        />
                        {/* Entity Name */}
                        <text
                          textAnchor="middle"
                          alignmentBaseline="middle"
                          fill={flagged ? '#991B1B' : '#2C2B2A'}
                          fontSize="11"
                          fontWeight="bold"
                          y="-5"
                        >
                          {ent.name}
                        </text>
                        {/* Entity Role */}
                        <text
                          textAnchor="middle"
                          alignmentBaseline="middle"
                          fill={flagged ? '#EF4444' : '#847E76'}
                          fontSize="8"
                          fontWeight="bold"
                          y="10"
                        >
                          {ent.role}
                        </text>
                        {/* Red Flag Badge in SVG */}
                        {flagged && (
                          <g transform="translate(46, -18)">
                            <circle r="6" fill="#EF4444" />
                            <text
                              textAnchor="middle"
                              alignmentBaseline="middle"
                              fill="white"
                              fontSize="8"
                              y="0.5"
                            >
                              !
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
