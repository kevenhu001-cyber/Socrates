import { create } from 'zustand';

export type VoiceInputPhase = 'idle' | 'starting' | 'listening' | 'processing';

interface VoiceInputSnapshot {
  phase: VoiceInputPhase;
  surface: 'chat' | 'topic' | null;
  label: string;
  elapsedSeconds: number;
  transcript: string;
  speaking: boolean;
}

interface VoiceInputActions {
  begin: (surface: 'chat' | 'topic', label: string) => void;
  setPhase: (phase: VoiceInputPhase, label?: string) => void;
  setElapsedSeconds: (elapsedSeconds: number) => void;
  setTranscript: (transcript: string) => void;
  setSpeaking: (speaking: boolean) => void;
  reset: () => void;
}

export type VoiceInputStore = VoiceInputSnapshot & VoiceInputActions;

const initialSnapshot: VoiceInputSnapshot = {
  phase: 'idle',
  surface: null,
  label: '',
  elapsedSeconds: 0,
  transcript: '',
  speaking: false,
};

export const useVoiceInputStore = create<VoiceInputStore>((set) => ({
  ...initialSnapshot,
  begin: (surface, label) => set({ ...initialSnapshot, phase: 'starting', surface, label }),
  setPhase: (phase, label) => set((state) => ({ ...state, phase, label: label ?? state.label })),
  setElapsedSeconds: (elapsedSeconds) => set({ elapsedSeconds }),
  setTranscript: (transcript) => set({ transcript }),
  setSpeaking: (speaking) => set({ speaking }),
  reset: () => set(initialSnapshot),
}));
