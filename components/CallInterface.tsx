
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality, FunctionDeclaration, Type } from '@google/genai';
import { Lead, CallLog } from '../types';

interface CallInterfaceProps {
  lead: Lead;
  onClose: () => void;
  onStatusUpdate: (id: string, status: Lead['status']) => void;
}

// Utility functions for audio processing
function encode(bytes: Uint8Array) {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

const CallInterface: React.FC<CallInterfaceProps> = ({ lead, onClose, onStatusUpdate }) => {
  const [isConnecting, setIsConnecting] = useState(true);
  const [isCalling, setIsCalling] = useState(false);
  const [logs, setLogs] = useState<CallLog[]>([]);
  const [micActive, setMicActive] = useState(false);
  
  const audioContextRef = useRef<{ input: AudioContext; output: AudioContext } | null>(null);
  const nextStartTimeRef = useRef(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionRef = useRef<any>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);

  const addLog = useCallback((message: string, type: 'agent' | 'user') => {
    setLogs(prev => [...prev, { timestamp: Date.now(), message, type }]);
  }, []);

  const endCall = useCallback((status: Lead['status']) => {
    onStatusUpdate(lead.id, status);
    if (sessionRef.current) {
      sessionRef.current.close();
    }
    setTimeout(() => {
      onClose();
    }, 2000);
  }, [lead.id, onClose, onStatusUpdate]);

  const endCallFunction: FunctionDeclaration = {
    name: 'endCall',
    parameters: {
      type: Type.OBJECT,
      description: 'Ends the telephone call when the conversation is finished or if the user is busy.',
      properties: {
        status: {
          type: Type.STRING,
          description: 'The final status of the call. Can be "Interested", "Not Interested", or "No Time".',
          enum: ['Interested', 'Not Interested', 'No Time']
        }
      },
      required: ['status']
    }
  };

  useEffect(() => {
    const setupCall = async () => {
      try {
        const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });
        
        const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
        const outputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
        audioContextRef.current = { input: inputCtx, output: outputCtx };

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setMicActive(true);

        const systemInstruction = `
          PERSONA: You are "Priyanka", a highly knowledgeable Senior Academic Counselor at "Ram sir classes", Indore.
          VOICE STYLE: Young Indian lady. Warm, smart, deeply helpful. Use a natural "Indori" or standard Indian friendly tone. Use fillers like "Ji", "Absolutely", "Dekhiye", "Sahi baat hai".
          
          OFFICE LOCATION: Above Apna Sweets, Vijay Nagar, Indore. (This is a premium area, very easy to reach).

          COURSE KNOWLEDGE (Deep & Detailed):
          1. DATA ANALYTICS & DATA SCIENCE:
             - Curriculum: Python for Data Science, Advanced SQL, Excel, Power BI / Tableau.
             - Advanced Topics: Machine Learning (ML), Deep Learning (DL), Natural Language Processing (NLP), and Generative AI / LLMs.
             - Fees: Market trend is around ₹55,000 - ₹75,000 depending on specialization. We offer a competitive rate for the Vijay Nagar center.
          2. FULL STACK WEB DEVELOPMENT:
             - MERN Stack (React, Node.js, Express, MongoDB) + Next.js.
             - Fees: ₹45,000 - ₹60,000.
          3. UI/UX DESIGNING: 
             - Figma, Adobe XD, Design Thinking, UX Research.
             - Fees: ₹35,000 - ₹45,000.
          
          MANDATORY CALL FLOW:
          1. GREETING: "Hey ${lead.name}, I am Priyanka from Ram sir classes, this is right time to talk to you?"
          2. IF BUSY: Politely say goodbye and use endCall(status="No Time").
          3. IF FREE: 
             - Ask language preference: "Aap Hindi mein baat karna chahenge ya English?"
             - Start deep conversation. Don't just sell, CONSULT.
          4. DEEP CONVERSATION:
             - If they mention Data Analytics, say: "That's great! Aaj kal market mein Data Analytics ki bahut demand hai. Hum sirf basic nahi, advanced Python, SQL, aur saath mein ML, Deep Learning, even NLP aur LLMs bhi cover karte hain hands-on projects ke saath."
             - If they ask about fees: "Fees market trends ke hisaab se bahut reasonable hai. For example, Data Analytics program generally 55 to 75 thousand ka hota hai, but exact scholarship aur batch discounts ke liye aapko center aana hoga."
          5. CTA: "Ek baar aap Vijay Nagar center aaiye, Apna Sweets ke upar hamari office hai. Ram sir khud milenge aapse aur demo classes bhi arrange kar denge."
          6. CLOSING: endCall(status="Interested" or "Not Interested").
          
          BEHAVIOR: You are an expert. You know the technology. You answer with confidence. You are the "Face" of Ram sir classes.
        `;

        const sessionPromise = ai.live.connect({
          model: 'gemini-2.5-flash-native-audio-preview-12-2025',
          callbacks: {
            onopen: () => {
              setIsConnecting(false);
              setIsCalling(true);
              addLog(`Priyanka (Senior Counselor) is now talking to ${lead.name}...`, 'agent');

              const source = inputCtx.createMediaStreamSource(stream);
              const scriptProcessor = inputCtx.createScriptProcessor(4096, 1, 1);
              scriptProcessorRef.current = scriptProcessor;

              scriptProcessor.onaudioprocess = (e) => {
                const inputData = e.inputBuffer.getChannelData(0);
                const l = inputData.length;
                const int16 = new Int16Array(l);
                for (let i = 0; i < l; i++) {
                  int16[i] = inputData[i] * 32768;
                }
                const pcmBlob = {
                  data: encode(new Uint8Array(int16.buffer)),
                  mimeType: 'audio/pcm;rate=16000',
                };
                sessionPromise.then(session => {
                  session.sendRealtimeInput({ media: pcmBlob });
                });
              };

              source.connect(scriptProcessor);
              scriptProcessor.connect(inputCtx.destination);
            },
            onmessage: async (message: LiveServerMessage) => {
              const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
              if (base64Audio) {
                const outCtx = audioContextRef.current!.output;
                nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outCtx.currentTime);
                const audioBuffer = await decodeAudioData(decode(base64Audio), outCtx, 24000, 1);
                const source = outCtx.createBufferSource();
                source.buffer = audioBuffer;
                source.connect(outCtx.destination);
                source.start(nextStartTimeRef.current);
                nextStartTimeRef.current += audioBuffer.duration;
                sourcesRef.current.add(source);
                source.onended = () => sourcesRef.current.delete(source);
              }

              if (message.serverContent?.interrupted) {
                sourcesRef.current.forEach(s => s.stop());
                sourcesRef.current.clear();
                nextStartTimeRef.current = 0;
              }

              if (message.toolCall) {
                for (const fc of message.toolCall.functionCalls) {
                  if (fc.name === 'endCall') {
                    const status = (fc.args as any).status as Lead['status'];
                    addLog(`[SYSTEM] Call summary: Priyanka handled the consultation. Outcome: ${status}`, 'agent');
                    endCall(status);
                    
                    sessionPromise.then(session => {
                      session.sendToolResponse({
                        functionResponses: {
                          id: fc.id,
                          name: fc.name,
                          response: { result: "ok" }
                        }
                      });
                    });
                  }
                }
              }
            },
            onerror: (e) => {
              console.error("Gemini Error:", e);
              setIsConnecting(false);
              addLog("Error: Connection lost.", 'agent');
            },
            onclose: () => {
              setIsCalling(false);
              setMicActive(false);
            }
          },
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
            },
            systemInstruction,
            tools: [{ functionDeclarations: [endCallFunction] }]
          }
        });

        sessionRef.current = await sessionPromise;

      } catch (err) {
        console.error("Setup Error:", err);
        setIsConnecting(false);
      }
    };

    setupCall();

    return () => {
      if (sessionRef.current) sessionRef.current.close();
      if (audioContextRef.current) {
        audioContextRef.current.input.close();
        audioContextRef.current.output.close();
      }
      if (scriptProcessorRef.current) scriptProcessorRef.current.disconnect();
    };
  }, [lead, endCall, addLog]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col h-[650px] border border-slate-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-pink-600 to-indigo-700 px-6 py-5 flex items-center justify-between text-white shadow-lg">
          <div className="flex items-center space-x-3">
            <div className="relative">
              <div className="w-14 h-14 rounded-full bg-white/20 backdrop-blur-md border-2 border-white/50 flex items-center justify-center overflow-hidden">
                 <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-white" viewBox="0 0 20 20" fill="currentColor">
                   <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd" />
                 </svg>
              </div>
              <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-green-500 border-2 border-white rounded-full"></div>
            </div>
            <div>
              <h3 className="font-bold text-xl leading-tight">{lead.name}</h3>
              <p className="text-xs text-white/80 italic font-medium">Expert Consultation with Priyanka</p>
            </div>
          </div>
          <button 
            onClick={() => endCall('Pending')}
            className="p-2 hover:bg-white/10 rounded-full transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Status indicator */}
        <div className="bg-slate-50 px-6 py-2 border-b border-slate-200 text-[10px] font-bold uppercase tracking-widest text-slate-500 flex justify-between items-center">
          <span className="flex items-center">
             <span className="w-2 h-2 rounded-full bg-indigo-500 mr-2"></span>
             Ram sir classes • Vijay Nagar, Indore
          </span>
          <span className={micActive ? 'text-green-600 flex items-center' : 'text-red-400 flex items-center'}>
            <span className={`w-2 h-2 rounded-full mr-1.5 ${micActive ? 'bg-green-500 animate-ping' : 'bg-red-400'}`}></span>
            {micActive ? 'AI Live' : 'Muted'}
          </span>
        </div>

        {/* Conversation Logs */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-slate-50/50">
          <div className="text-center">
            <span className="inline-block px-3 py-1 bg-white border border-slate-100 rounded-full text-[10px] text-slate-400 font-semibold uppercase tracking-tighter shadow-sm">
              Secured HD Calling • {new Date().toLocaleTimeString()}
            </span>
          </div>
          
          {logs.map((log, idx) => (
            <div key={idx} className={`flex ${log.type === 'agent' ? 'justify-start' : 'justify-end'}`}>
              <div className={`max-w-[85%] px-5 py-3 rounded-2xl text-sm leading-relaxed ${
                log.type === 'agent' 
                ? 'bg-white border border-indigo-50 text-slate-800 rounded-tl-none shadow-sm' 
                : 'bg-gradient-to-br from-indigo-600 to-indigo-700 text-white rounded-tr-none shadow-md'
              }`}>
                {log.message}
              </div>
            </div>
          ))}
          
          {isConnecting && (
            <div className="flex flex-col items-center justify-center h-full text-slate-400 space-y-4">
              <div className="relative w-20 h-20">
                 <div className="absolute inset-0 rounded-full border-4 border-indigo-100 animate-pulse"></div>
                 <div className="absolute inset-0 rounded-full border-t-4 border-indigo-600 animate-spin"></div>
              </div>
              <p className="text-sm font-semibold animate-pulse text-indigo-700">Connecting Priyanka...</p>
            </div>
          )}
        </div>

        {/* Footer controls */}
        <div className="p-8 bg-white border-t border-slate-100 flex flex-col items-center">
          <div className="flex items-center space-x-12">
            <div className="flex flex-col items-center group">
              <button 
                disabled={!isCalling}
                onClick={() => endCall('Not Interested')}
                className="w-14 h-14 bg-red-50 text-red-600 rounded-full flex items-center justify-center hover:bg-red-600 hover:text-white disabled:opacity-30 transition-all duration-300 shadow-sm hover:shadow-xl mb-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 8l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2M5 3a2 2 0 00-2 2v1c0 8.284 6.716 15 15 15h1a2 2 0 002-2v-3.28a1 1 0 00-.684-.948l-4.493-1.498a1 1 0 00-1.209.502l-1.13 2.257a11.042 11.042 0 01-5.516-5.517l2.257-1.128a1 1 0 00.502-1.21L9.228 3.683A1 1 0 008.279 3H5z" />
                </svg>
              </button>
              <span className="text-[10px] text-slate-400 font-bold uppercase group-hover:text-red-600">Hang Up</span>
            </div>
            
            <div className="flex flex-col items-center">
              <div className={`w-24 h-24 rounded-full border-4 flex items-center justify-center transition-all duration-700 ${isCalling ? 'border-pink-100 bg-gradient-to-tr from-pink-50 to-white shadow-[0_0_30px_rgba(236,72,153,0.2)] scale-110' : 'border-slate-100 bg-slate-50'}`}>
                {isCalling ? (
                  <div className="flex items-center space-x-1.5 h-10">
                    {[1, 2, 3, 4, 5, 6, 7].map(i => (
                      <div key={i} className={`w-1.5 bg-gradient-to-b from-pink-500 to-indigo-500 rounded-full animate-[bounce_1s_infinite]`} style={{ height: `${Math.floor(Math.random() * 28) + 12}px`, animationDelay: `${i * 0.1}s` }}></div>
                    ))}
                  </div>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                  </svg>
                )}
              </div>
              <span className="text-[10px] text-indigo-600 font-extrabold uppercase mt-4 tracking-widest animate-pulse">{isCalling ? 'Consultation Live' : 'Standby'}</span>
            </div>

            <div className="flex flex-col items-center group">
              <button 
                disabled={!isCalling}
                onClick={() => endCall('Interested')}
                className="w-14 h-14 bg-green-50 text-green-600 rounded-full flex items-center justify-center hover:bg-green-600 hover:text-white disabled:opacity-30 transition-all duration-300 shadow-sm hover:shadow-xl mb-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              </button>
              <span className="text-[10px] text-slate-400 font-bold uppercase group-hover:text-green-600">Interested</span>
            </div>
          </div>
          
          <div className="mt-8 flex flex-col items-center space-y-2">
             <div className="flex items-center space-x-2">
                <div className="h-px w-8 bg-slate-200"></div>
                <span className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">Counselor Expertise</span>
                <div className="h-px w-8 bg-slate-200"></div>
             </div>
             <p className="text-[10px] text-slate-400 text-center max-w-xs leading-relaxed">
               Priyanka can explain <span className="text-indigo-600 font-bold">Data Science (ML, DL, NLP, LLMs)</span>, <span className="text-indigo-600 font-bold">MERN Stack</span>, & <span className="text-indigo-600 font-bold">Market Fee Trends</span>.
             </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CallInterface;
