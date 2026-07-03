import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import apiClient from '../api';
import Shell from '../components/Shell';

// Sortable item component
function SortableEventCard({ id, event, isFloating }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`p-4 mb-3 border rounded-xl bg-white shadow-sm cursor-grab active:cursor-grabbing ${isFloating ? 'border-amber-200' : 'border-blue-200'}`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-mono font-semibold text-muted bg-slate-50 px-2 py-1 rounded">
          {event.date || 'Unanchored'}
        </span>
        {isFloating && <span className="text-[9px] uppercase tracking-wider font-bold text-amber-600 bg-amber-50 px-2 py-1 rounded-full">Floating</span>}
      </div>
      <p className="text-[13px] text-slate font-medium leading-relaxed">
        {event.event || event.eventSummary}
      </p>
    </div>
  );
}

export default function Whiteboard() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [timelineEvents, setTimelineEvents] = useState([]);
  const [floatingEvents, setFloatingEvents] = useState([]);
  const [activeId, setActiveId] = useState(null);
  
  const [theoryName, setTheoryName] = useState('New Defense Theory');
  const [savedTheories, setSavedTheories] = useState([]);
  const [selectedTheoryId, setSelectedTheoryId] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  useEffect(() => {
    // Load events from stitch cache (default initial state)
    const cached = sessionStorage.getItem(`prama_stitch_${id}`);
    let defaultAnchored = [];
    let defaultFloating = [];
    if (cached) {
      const data = JSON.parse(cached);
      const evs = data.timeline || [];
      defaultAnchored = evs.filter(e => !e.isFloating).map((e, idx) => ({ ...e, uid: `anchored-${idx}` }));
      defaultFloating = evs.filter(e => e.isFloating).map((e, idx) => ({ ...e, uid: `floating-${idx}` }));
      setTimelineEvents(defaultAnchored);
      setFloatingEvents(defaultFloating);
    }
    
    // Fetch saved theories
    apiClient.get(`/api/cases/${encodeURIComponent(id)}/theories`)
      .then(res => setSavedTheories(res.data))
      .catch(err => console.error('Failed to load theories', err))
      .finally(() => setLoading(false));
  }, [id]);

  const loadTheory = (theoryId) => {
    if (!theoryId) {
      // Reload from cache
      const cached = sessionStorage.getItem(`prama_stitch_${id}`);
      if (cached) {
        const data = JSON.parse(cached);
        const evs = data.timeline || [];
        setTimelineEvents(evs.filter(e => !e.isFloating).map((e, idx) => ({ ...e, uid: `anchored-${idx}` })));
        setFloatingEvents(evs.filter(e => e.isFloating).map((e, idx) => ({ ...e, uid: `floating-${idx}` })));
      }
      setTheoryName('New Defense Theory');
      setSelectedTheoryId('');
      return;
    }
    
    const theory = savedTheories.find(t => t._id === theoryId);
    if (theory) {
      setTheoryName(theory.name);
      setSelectedTheoryId(theory._id);
      
      const loadedAnchored = [];
      const loadedFloating = []; // We don't save floating in the theory schema right now, but let's just load what's placed
      
      // Map theory events back to timelineEvents
      theory.events.forEach((ev, idx) => {
        loadedAnchored.push({
          date: ev.date,
          event: ev.eventSummary,
          isFloating: false,
          uid: `loaded-anchored-${idx}`
        });
      });
      
      setTimelineEvents(loadedAnchored);
      // For a proper implementation, we should diff against the stitch cache to put the rest in floatingEvents,
      // but for now, we just clear floating or keep them.
      setFloatingEvents([]);
    }
  };

  const handleDragStart = (event) => {
    setActiveId(event.active.id);
  };

  const handleDragOver = (event) => {
    const { active, over } = event;
    if (!over) return;
    
    // Support moving items between lists (Floating <-> Timeline)
    // Simplified for this prototype, sticking to reordering within Timeline or pulling from Floating to Timeline.
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;
    
    if (over && active.id !== over.id) {
      // Find if we are reordering in timeline
      setTimelineEvents((items) => {
        const oldIndex = items.findIndex((i) => i.uid === active.id);
        const newIndex = items.findIndex((i) => i.uid === over.id);
        
        if (oldIndex !== -1 && newIndex !== -1) {
          return arrayMove(items, oldIndex, newIndex);
        }
        return items;
      });
    }

    // Moving from floating to timeline (simplified approach: if dropped on timeline list)
    if (active.id.toString().startsWith('floating-')) {
      const floatingItemIndex = floatingEvents.findIndex(i => i.uid === active.id);
      if (floatingItemIndex !== -1) {
        const item = floatingEvents[floatingItemIndex];
        // Move to timeline (bottom for now, robust drop targets can be added)
        setTimelineEvents([...timelineEvents, { ...item, isFloating: false, uid: `placed-${Date.now()}` }]);
        setFloatingEvents(floatingEvents.filter(i => i.uid !== active.id));
      }
    }

    setActiveId(null);
  };

  const saveTheory = async () => {
    try {
      const payload = {
        name: theoryName,
        events: timelineEvents.map((e, idx) => ({
          date: e.date,
          position: idx,
          isPlaced: e.uid.startsWith('placed'),
          eventSummary: e.event || e.eventSummary,
        }))
      };

      if (selectedTheoryId) {
        await apiClient.put(`/api/cases/${encodeURIComponent(id)}/theories/${selectedTheoryId}`, payload);
      } else {
        const res = await apiClient.post(`/api/cases/${encodeURIComponent(id)}/theories`, payload);
        setSavedTheories([res.data, ...savedTheories]);
        setSelectedTheoryId(res.data._id);
      }
      alert('Theory saved successfully!');
    } catch (err) {
      alert('Failed to save theory.');
    }
  };

  if (loading) return <Shell><div className="p-8">Loading Whiteboard...</div></Shell>;

  return (
    <Shell>
      <div className="flex flex-col h-full bg-[#F9F8F6]">
        {/* Header */}
        <div className="px-5 py-3 border-b border-border bg-white flex justify-between items-center z-10 shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-[11px] font-mono text-muted">{id}</span>
            <span className="text-border">·</span>
            <select
              value={selectedTheoryId}
              onChange={(e) => loadTheory(e.target.value)}
              className="text-xs bg-slate-100 text-slate rounded px-2 py-1 outline-none border border-slate-200"
            >
              <option value="">Start New Theory</option>
              {savedTheories.map(t => (
                <option key={t._id} value={t._id}>{t.name}</option>
              ))}
            </select>
            <span className="text-border">·</span>
            <input 
              value={theoryName}
              onChange={e => setTheoryName(e.target.value)}
              className="text-sm font-bold text-slate outline-none bg-transparent w-64"
              placeholder="Theory Name"
            />
          </div>
          <div className="flex gap-2">
            <button onClick={() => navigate(`/case/${encodeURIComponent(id)}/chronology`)} className="px-3 py-1.5 text-xs text-slate bg-gray-100 hover:bg-gray-200 rounded-lg font-medium transition-colors">
              Exit Whiteboard
            </button>
            <button onClick={saveTheory} className="px-4 py-1.5 text-xs text-white bg-[#5F9EA0] hover:bg-[#4f8e90] rounded-lg font-bold tracking-wide uppercase transition-colors">
              Save Theory
            </button>
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          <DndContext 
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
          >
            {/* Timeline Lane */}
            <div className="flex-1 p-6 overflow-y-auto">
              <h3 className="text-sm font-bold text-slate uppercase tracking-widest mb-6">Master Timeline</h3>
              <div className="max-w-xl mx-auto">
                <SortableContext items={timelineEvents.map(e => e.uid)} strategy={verticalListSortingStrategy}>
                  {timelineEvents.map(ev => (
                    <SortableEventCard key={ev.uid} id={ev.uid} event={ev} isFloating={false} />
                  ))}
                </SortableContext>
              </div>
            </div>

            {/* Floating Lane (Sidebar) */}
            <div className="w-[320px] bg-white border-l border-border p-5 flex flex-col shrink-0">
              <h3 className="text-[11px] font-bold text-amber-700 uppercase tracking-widest mb-4">Unanchored Evidence</h3>
              <div className="flex-1 overflow-y-auto">
                <SortableContext items={floatingEvents.map(e => e.uid)} strategy={verticalListSortingStrategy}>
                  {floatingEvents.map(ev => (
                    <SortableEventCard key={ev.uid} id={ev.uid} event={ev} isFloating={true} />
                  ))}
                </SortableContext>
                {floatingEvents.length === 0 && (
                  <div className="text-center text-xs text-muted py-10 border-2 border-dashed border-border rounded-xl">
                    All evidence placed
                  </div>
                )}
              </div>
            </div>

            <DragOverlay>
              {activeId ? (
                <div className="p-4 border-2 border-blue-400 bg-white shadow-xl rounded-xl opacity-80 cursor-grabbing scale-105 transition-transform">
                  Moving event...
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </div>
      </div>
    </Shell>
  );
}
