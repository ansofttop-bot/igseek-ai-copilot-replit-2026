// The tool-menu fixture does not instantiate a microphone, voice service or real Firebase client.
export function useVoiceInput(){return {recording:false,transcribing:false,toggle(){},stop(){}};}
