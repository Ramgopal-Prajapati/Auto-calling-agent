
import React, { useState, useCallback, useEffect } from 'react';
import LeadForm from './components/LeadForm';
import LeadTable from './components/LeadTable';
import CallInterface from './components/CallInterface';
import { Lead } from './types';

const App: React.FC = () => {
  const [leads, setLeads] = useState<Lead[]>(() => {
    const saved = localStorage.getItem('devix_leads');
    return saved ? JSON.parse(saved) : [];
  });
  const [activeLead, setActiveLead] = useState<Lead | null>(null);

  useEffect(() => {
    localStorage.setItem('devix_leads', JSON.stringify(leads));
  }, [leads]);

  const initiateCall = useCallback((lead: Lead) => {
    setActiveLead(lead);
  }, []);

  const addLead = useCallback((leadData: Omit<Lead, 'id' | 'status' | 'createdAt'>) => {
    const newLead: Lead = {
      ...leadData,
      id: Math.random().toString(36).substr(2, 9),
      status: 'Pending',
      createdAt: Date.now(),
    };
    setLeads(prev => [newLead, ...prev]);
    // Automatically trigger the call when a new lead is added
    initiateCall(newLead);
  }, [initiateCall]);

  const updateLeadStatus = useCallback((id: string, status: Lead['status']) => {
    setLeads(prev => prev.map(lead => lead.id === id ? { ...lead, status } : lead));
  }, []);

  const closeCall = useCallback(() => {
    setActiveLead(null);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 px-6 py-4 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="bg-indigo-600 p-2 rounded-lg">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
              </svg>
            </div>
            <h1 className="text-xl font-bold text-slate-900">Ram sir classes - Admin Panel</h1>
          </div>
          <div className="text-sm text-slate-500 font-medium">
            AI Auto-Calling Agent Dashboard
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-1">
            <LeadForm onSubmit={addLead} />
          </div>
          <div className="lg:col-span-2">
            <LeadTable 
              leads={leads} 
              onCall={initiateCall} 
            />
          </div>
        </div>
      </main>

      {activeLead && (
        <CallInterface 
          lead={activeLead} 
          onClose={closeCall} 
          onStatusUpdate={updateLeadStatus}
        />
      )}
    </div>
  );
};

export default App;
